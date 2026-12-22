"use client"

import { useEffect, useState } from "react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { CollisionDecision, CollisionRow } from "@/lib/billing/collisionWorksheet"
import { toBillingOverrideLineItemId } from "@/lib/finance/manualBillingOverridesUi"
import { formatAUD } from "@/lib/format/money"
import { cn } from "@/lib/utils"

export type BillingCollisionWorksheetProps = {
  open: boolean
  rows: CollisionRow[]
  onConfirm: (choices: { lineItemId: string; decision: CollisionDecision }[]) => void
  onCancel: () => void
}

const LABELS: Record<CollisionDecision, string> = {
  keep_shape_delta: "Keep my months",
  rescale: "Scale every month",
  recalc_auto: "Use automatic amounts",
}

/** One plain sentence under each row's choice: what happens to its billing months. */
function choiceHint(decision: CollisionDecision, row: CollisionRow): string {
  if (decision === "rescale") return "Every month goes up or down by the same percentage."
  if (decision === "recalc_auto") return "Your months are replaced with the automatic amounts from the line's dates."
  const month = String(row.balancingMonth ?? "").trim() || row.months.at(-1)?.month
  return month
    ? `Your months stay as typed. The difference goes into ${month}.`
    : "Your months stay as typed. The difference goes into the balancing month."
}

/**
 * PC4 — pause before publish when manual-billing lines' media totals changed.
 * Only affected lines appear. Default = keep_shape_delta.
 */
export function BillingCollisionWorksheet({
  open,
  rows,
  onConfirm,
  onCancel,
}: BillingCollisionWorksheetProps) {
  const [choices, setChoices] = useState<Map<string, CollisionDecision>>(new Map())

  useEffect(() => {
    if (!open) return
    const m = new Map<string, CollisionDecision>()
    // MB-11: choices Map keyed on canonical bare id.
    for (const r of rows) m.set(toBillingOverrideLineItemId(r.lineItemId), "keep_shape_delta")
    setChoices(m)
  }, [open, rows])

  const setAll = (decision: CollisionDecision) => {
    const next = new Map<string, CollisionDecision>()
    for (const r of rows) next.set(toBillingOverrideLineItemId(r.lineItemId), decision)
    setChoices(next)
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
      <AlertDialogContent className="max-w-3xl">
        <AlertDialogHeader>
          <AlertDialogTitle>Check billing you set by hand</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                You typed the billing months for these lines yourself. Their media total has changed
                since, so the months no longer add up. Choose what to do with each line&apos;s
                billing months.
              </p>
              <p>Only lines whose total changed are shown.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm text-muted-foreground">Set every line to:</span>
          {(Object.keys(LABELS) as CollisionDecision[]).map((k) => (
            <Button key={k} type="button" size="sm" variant="outline" onClick={() => setAll(k)}>
              {LABELS[k]}
            </Button>
          ))}
        </div>

        <div className="max-h-[50vh] overflow-auto rounded-input border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Line</TableHead>
                <TableHead className="text-right">Billed total</TableHead>
                <TableHead className="text-right">New media total</TableHead>
                <TableHead className="text-right">Difference</TableHead>
                <TableHead>What to do</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const canonId = toBillingOverrideLineItemId(r.lineItemId)
                const decision = choices.get(canonId) ?? "keep_shape_delta"
                return (
                  <TableRow key={canonId}>
                    <TableCell className="max-w-[14rem] truncate text-sm" title={r.label}>
                      {r.label || r.lineItemId}
                    </TableCell>
                    <TableCell className="num text-right text-sm">{formatAUD(r.oldTotal)}</TableCell>
                    <TableCell className="num text-right text-sm">
                      {formatAUD(r.newTotal)}
                      {Math.abs(r.newTotal) < 0.005 ? (
                        <span className="block text-xs text-status-critical-fg">
                          Now $0. Check this is right.
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num text-right text-sm",
                        r.delta < 0 ? "text-status-critical-fg" : "text-foreground"
                      )}
                    >
                      {formatAUD(r.delta)}
                    </TableCell>
                    <TableCell>
                      <select
                        aria-label={`What to do with ${r.label || r.lineItemId}`}
                        aria-describedby={`${canonId}-hint`}
                        className="h-8 w-full rounded-input border border-border bg-background px-2 text-xs"
                        value={decision}
                        onChange={(e) => {
                          const v = e.target.value as CollisionDecision
                          setChoices((prev) => {
                            const next = new Map(prev)
                            next.set(canonId, v)
                            return next
                          })
                        }}
                      >
                        {(Object.keys(LABELS) as CollisionDecision[]).map((k) => (
                          <option key={k} value={k}>
                            {LABELS[k]}
                          </option>
                        ))}
                      </select>
                      <span id={`${canonId}-hint`} className="mt-1 block text-xs text-muted-foreground">
                        {choiceHint(decision, r)}
                      </span>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        <AlertDialogFooter className="flex-col gap-2 sm:flex-row sm:justify-end">
          <AlertDialogCancel
            type="button"
            onClick={(e) => {
              e.preventDefault()
              onCancel()
            }}
          >
            Go back, change nothing
          </AlertDialogCancel>
          <Button
            type="button"
            className={buttonVariants()}
            onClick={() => {
              onConfirm(
                rows.map((r) => ({
                  lineItemId: r.lineItemId,
                  decision:
                    choices.get(toBillingOverrideLineItemId(r.lineItemId)) ??
                    "keep_shape_delta",
                }))
              )
            }}
          >
            Use these choices and continue
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
