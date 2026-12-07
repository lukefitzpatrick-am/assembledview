"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { format, parseISO } from "date-fns"

import { Badge } from "@/components/ui/badge"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorState, LoadingState } from "@/components/ui/states"
import { formatMoney } from "@/lib/format/money"
import type { UnmappedDeliveryRow, UnmappedSuggestionKind } from "@/lib/pacing/admin/unmappedDelivery"
import { PLAN_CHECK_AFTER_DAYS } from "@/lib/pacing/admin/planUnmatchedDelivery"
import { relabelsHref } from "@/lib/pacing/relabel/shared/relabelPageUrl"

const numberFmt = new Intl.NumberFormat("en-AU")

const KIND_LABEL: Record<UnmappedSuggestionKind, string> = {
  relabel: "Move to line",
  match: "Check on Match",
  add_line: "Not on plan",
  rename: "No line id",
}

function day(iso: string): string {
  return iso ? format(parseISO(iso), "d MMM") : "-"
}

/** The one-click fix for a row, or null when the fix is a rename at the platform. */
function fixFor(row: UnmappedDeliveryRow, mbaNumber: string) {
  const s = row.suggestion
  if (s.kind === "relabel") {
    return { href: relabelsHref({ line: s.lineItemId, channel: row.channel, entity: row.platformEntityId }), label: "Move to line" }
  }
  if (s.kind === "match") return { href: relabelsHref({ mba: s.mba ?? mbaNumber }), label: "Open Match" }
  if (s.kind === "add_line") {
    return { href: `/mediaplans/mba/${encodeURIComponent(mbaNumber)}/edit`, label: "Add the line" }
  }
  return null
}

/**
 * D5 step 1: on the plan's trafficking page, delivery that carries this plan's
 * number but landed on no line. Hidden while the unmapped_delivery switch is off.
 */
export function PlanUnmatchedDeliveryPanel({ mbaNumber }: { mbaNumber: string }) {
  const [rows, setRows] = useState<UnmappedDeliveryRow[] | null>(null)
  const [hidden, setHidden] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    setRows(null)
    try {
      const r = await fetch(`/api/mediaplans/mba/${encodeURIComponent(mbaNumber)}/unmatched-delivery`, {
        credentials: "include",
      })
      if (r.status === 404) return setHidden(true)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      setRows(((await r.json()) as { rows: UnmappedDeliveryRow[] }).rows)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setRows([])
    }
  }, [mbaNumber])

  useEffect(() => {
    void load()
  }, [load])

  if (hidden) return null

  return (
    <Card data-plan-unmatched-delivery="">
      <CardHeader>
        <CardTitle className="text-base">Delivery not on a line</CardTitle>
        <CardDescription>
          Platform delivery in the last 30 days that carries {mbaNumber} but did not land on a plan line, unmatched for{" "}
          {PLAN_CHECK_AFTER_DAYS} days or more. Fix it at the source where you can: put the line id in the platform name.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorState title="Could not load unmatched delivery" message={error} onRetry={() => void load()} />
        ) : rows == null ? (
          <LoadingState rows={2} />
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing to fix: all of this plan&apos;s delivery is on a line.</p>
        ) : (
          <div className="overflow-auto rounded-card border border-border">
            <table className="w-full text-xs">
              <thead className="bg-muted/40">
                <tr className="text-left">
                  <th className="p-2">Platform</th>
                  <th className="p-2">Name</th>
                  <th className="p-2">First seen</th>
                  <th className="p-2 text-right">Spend</th>
                  <th className="p-2 text-right">Impressions</th>
                  <th className="p-2">What to do</th>
                  <th className="p-2">Fix</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const fix = fixFor(row, mbaNumber)
                  return (
                    <tr key={`${row.channel}|${row.platformEntityId}`} className="border-t border-border align-top">
                      <td className="p-2">{row.channel}</td>
                      <td className="p-2 font-mono">{row.name}</td>
                      <td className="p-2 whitespace-nowrap">{day(row.firstDate)}</td>
                      <td className="num p-2 text-right">{formatMoney(row.spend)}</td>
                      <td className="num p-2 text-right">{numberFmt.format(row.impressions)}</td>
                      <td className="p-2">
                        <Badge variant={row.suggestion.kind === "relabel" ? "success" : "warning"}>
                          {KIND_LABEL[row.suggestion.kind]}
                        </Badge>
                        <div className="mt-1 text-muted-foreground">{row.suggestion.action}</div>
                      </td>
                      <td className="p-2">
                        {fix ? (
                          <Link
                            href={fix.href}
                            aria-label={`${fix.label} for ${row.name}`}
                            className={buttonVariants({ size: "sm", variant: "outline" })}
                          >
                            {fix.label}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">Rename at the platform</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
