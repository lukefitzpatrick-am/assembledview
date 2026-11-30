"use client"

/**
 * Billing for one MBA (work view, billing option A), admins only, loaded only
 * when pressed: sent invoices so far of the published plan's billing total,
 * from `GET /api/codex/billing` (`readMbaInvoiced`). Every figure comes from
 * the server; this only formats it. Above plan is shown as a warning.
 */
import { useState } from "react"
import { AlertTriangle, Receipt } from "lucide-react"

import { Button } from "@/components/ui/button"
import { codexGet } from "@/lib/codex/readFetch"
import type { MbaInvoicedView } from "@/lib/finance/abovePlan"
import { fromCents } from "@/lib/money/cents"
import { formatWholeMoney } from "@/lib/pacing/channel/lineCardFormat"

type State = { kind: "idle" } | { kind: "loading" } | { kind: "ready"; data: MbaInvoicedView } | { kind: "none"; message: string }

export function MbaBillingFigures({ data }: { data: MbaInvoicedView }) {
  if (!data.published) return <span className="text-xs text-muted-foreground">No published plan</span>
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 text-xs">
      <span className="num text-muted-foreground">
        {formatWholeMoney(fromCents(data.invoiced_cents))} invoiced of {formatWholeMoney(fromCents(data.plan_total_cents))}
        {data.invoiced_pct != null ? ` (${data.invoiced_pct}%)` : ""}
      </span>
      {data.above_plan_cents > 0 ? (
        <span className="inline-flex items-center gap-1 font-medium text-destructive" role="status">
          <AlertTriangle className="h-3 w-3" aria-hidden />
          {formatWholeMoney(fromCents(data.above_plan_cents))} above plan
        </span>
      ) : null}
    </span>
  )
}

export function MbaBillingChip({ mbaNumber }: { mbaNumber: string }) {
  const [state, setState] = useState<State>({ kind: "idle" })

  const load = async () => {
    setState({ kind: "loading" })
    try {
      const res = await codexGet(`billing?mba=${encodeURIComponent(mbaNumber)}`, { cache: "no-store" })
      if (!res.ok) {
        setState({ kind: "none", message: res.status === 403 ? "Billing is for admins" : res.status === 404 ? "No billing" : "Billing unavailable" })
        return
      }
      setState({ kind: "ready", data: (await res.json()) as MbaInvoicedView })
    } catch {
      setState({ kind: "none", message: "Billing unavailable" })
    }
  }

  if (state.kind === "ready") return <MbaBillingFigures data={state.data} />
  if (state.kind === "none") return <span className="text-xs text-muted-foreground">{state.message}</span>
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-6 px-2 text-xs"
      disabled={state.kind === "loading"}
      aria-label={`Show billing for ${mbaNumber}`}
      onClick={() => void load()}
    >
      <Receipt className="mr-1 h-3 w-3" aria-hidden />
      {state.kind === "loading" ? "Loading…" : "Billing"}
    </Button>
  )
}
