"use client"

import { Trash2 } from "lucide-react"
import { useId, useMemo, useState } from "react"
import type { UseFormReturn } from "react-hook-form"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { MoneyInput } from "@/components/ui/MoneyInput"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { isoMonthToScheduleMonthYear } from "@/lib/finance/computeCampaignFinancials"
import { formatAUD } from "@/lib/format/money"
import {
  campaignIsoMonths,
  EXTRA_FEES_MAX,
  extraFeeSchema,
  extraFeesTotalCents,
  type ExtraFee,
  type ExtraFeesInput,
} from "@/lib/mediaplan/extraFees"
import { fromCents, toCents } from "@/lib/money"

import type { PlanFormValues } from "./usePlanForm"

const SPREAD = "spread"

/** The plan's extra fees and the box's props, for both plan pages. */
export function usePlanExtraFees(form: UseFormReturn<PlanFormValues>) {
  const extraFees = form.watch("mp_extra_fees")
  const start = form.watch("mp_campaigndates_start")
  const end = form.watch("mp_campaigndates_end")
  const campaignMonths = useMemo(() => campaignIsoMonths(start, end), [start, end])
  const props = {
    value: extraFees,
    onChange: (next: ExtraFee[]) => form.setValue("mp_extra_fees", next, { shouldDirty: true }),
    campaignMonths,
  }
  // The fee compute's input: the same campaign months the server spreads over.
  const input = useMemo<ExtraFeesInput>(() => ({ fees: extraFees ?? [], campaignMonths }), [extraFees, campaignMonths])
  return { extraFees: input, props }
}

function billingLabel(month: string | null): string {
  return month == null ? "Spread across the campaign months" : isoMonthToScheduleMonthYear(month)
}

/**
 * Extra fees (Q1006-Q1011) for both plan pages: fixed dollar fees that go
 * into the fee total on the plan, the MBA, the workbook and the invoice.
 * Staff see each one here; clients only ever see the one fee total.
 */
export function PlanExtraFees(props: {
  value: readonly ExtraFee[]
  onChange: (next: ExtraFee[]) => void
  /** Campaign months as `YYYY-MM`, in order. */
  campaignMonths: readonly string[]
}) {
  const ids = useId()
  const [label, setLabel] = useState("")
  const [amount, setAmount] = useState<number | null>(null)
  const [month, setMonth] = useState<string>(SPREAD)
  const [error, setError] = useState<string | null>(null)

  const full = props.value.length >= EXTRA_FEES_MAX
  const monthOptions = [...props.campaignMonths]
  // A saved month the dates no longer cover stays pickable, so nothing moves on its own.
  for (const fee of props.value) {
    if (fee.month != null && !monthOptions.includes(fee.month)) monthOptions.push(fee.month)
  }

  const add = () => {
    const parsed = extraFeeSchema.safeParse({
      id: crypto.randomUUID(),
      label,
      amountCents: amount == null ? 0 : toCents(amount),
      month: month === SPREAD ? null : month,
    })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the description and amount")
      return
    }
    props.onChange([...props.value, parsed.data])
    setLabel("")
    setAmount(null)
    setMonth(SPREAD)
    setError(null)
  }

  return (
    <section
      aria-labelledby={`${ids}-heading`}
      className="flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-surface-panel shadow-e0"
    >
      <div className="border-b border-border bg-[var(--fill-track)] px-5 pb-3 pt-4">
        <h3 id={`${ids}-heading`} className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Extra fees
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Fixed fees added into the fee total on the plan, the MBA and the invoice. The client sees one fee total, not
          these rows. Amounts are ex GST.
        </p>
      </div>

      <div className="space-y-4 px-5 py-4">
        {props.value.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Description</TableHead>
                <TableHead>Billed</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="w-[52px]">
                  <span className="sr-only">Remove</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {props.value.map((fee) => (
                <TableRow key={fee.id}>
                  <TableCell>{fee.label}</TableCell>
                  <TableCell>
                    {billingLabel(fee.month)}
                    {fee.month != null && !props.campaignMonths.includes(fee.month) ? (
                      <span className="block text-xs text-tone-attention-fg">Outside the campaign dates</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="num text-right">{formatAUD(fromCents(fee.amountCents))}</TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove extra fee ${fee.label}`}
                      onClick={() => props.onChange(props.value.filter((f) => f.id !== fee.id))}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell colSpan={2} className="font-medium">
                  Total extra fees
                </TableCell>
                <TableCell className="num text-right font-semibold">
                  {formatAUD(fromCents(extraFeesTotalCents(props.value)))}
                </TableCell>
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">No extra fees on this plan.</p>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_1fr_1.5fr_auto] md:items-end">
          <div className="space-y-1">
            <Label htmlFor={`${ids}-label`}>Description</Label>
            <Input
              id={`${ids}-label`}
              value={label}
              maxLength={120}
              placeholder="For example, Set-up fee"
              onChange={(e) => setLabel(e.target.value)}
              disabled={full}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${ids}-error` : undefined}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${ids}-amount`}>Amount (ex GST)</Label>
            <MoneyInput
              id={`${ids}-amount`}
              value={amount}
              onChange={setAmount}
              disabled={full}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${ids}-error` : undefined}
              className="num"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${ids}-month`}>Billed</Label>
            <Select value={month} onValueChange={setMonth} disabled={full}>
              <SelectTrigger id={`${ids}-month`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SPREAD}>{billingLabel(null)}</SelectItem>
                {monthOptions.map((m) => (
                  <SelectItem key={m} value={m}>
                    {billingLabel(m)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="button" variant="outline" onClick={add} disabled={full}>
            Add extra fee
          </Button>
        </div>
        {error ? (
          <p id={`${ids}-error`} role="alert" className="text-sm text-tone-attention-fg">
            {error}
          </p>
        ) : null}
        {full ? (
          <p className="text-xs text-muted-foreground">A plan can hold {EXTRA_FEES_MAX} extra fees.</p>
        ) : null}
      </div>
    </section>
  )
}
