"use client"

import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ManualBillingSpreadsheetCostInput } from "@/components/billing/ManualBillingSpreadsheetCostInput"
import { sumDerivedLineFeesForMonth } from "@/lib/billing/seedLineFees"
import type { BillingMonth } from "@/lib/billing/types"
import { parseMoney } from "@/lib/money/parse"

import type { BillingCostKey, ManualBillingCellType } from "./manualBilling"
import { mediaKeyMap } from "./planChannels"

const num = (v: unknown) => parseMoney(v) ?? 0

/** A fee drift under this many dollars is rounding, so it is not shown. */
const FEE_DRIFT_SHOWN_FROM = 10

/**
 * The billing window's Fees, Ad Serving and Production section for both plan
 * pages (C-280 R3): the line-derived fee row, the derived fee against the
 * month sum, and a row per cost bucket with Reset, Pre-bill, a cell per month
 * (with the auto value under it) and the total.
 */
export function PlanManualBillingCosts(props: {
  mediaTypes: ReadonlyArray<{ name: string; component?: unknown }>
  /** Channel switch per media type name (`mp_search` and so on). */
  mediaFlags: Readonly<Record<string, boolean>>
  months: BillingMonth[]
  setMonths: (months: BillingMonth[]) => void
  /** The auto schedule the Auto values and Reset read. */
  autoMonths: BillingMonth[]
  formatter: Intl.NumberFormat
  costPreBill: Readonly<Record<BillingCostKey, boolean>>
  onCostPreBillToggle: (costKey: BillingCostKey, checked: boolean) => void
  onCostReset: (costKey: BillingCostKey) => void
  /** A typed cell left (the page's `handleManualBillingChange`). */
  onCellCommit: (monthIndex: number, type: ManualBillingCellType, raw: string, mediaKey?: string) => void
  /** The campaign fee the bursts work out to. */
  derivedCampaignFee: number
  /** The month fee totals the billing checks read, and that sum less the derived fee. */
  feeMonthSum: number
  feeDrift: number
  /** The plan's extra fees by month (`January 2026` to dollars). Set on the Extra fees box, not here. */
  extraFeesByMonth: Readonly<Record<string, number>>
}) {
  const { months, formatter } = props
  const derivedKeys = props.mediaTypes
    .filter((m) => m.name !== "mp_production" && props.mediaFlags[m.name] && m.component)
    .map((m) => mediaKeyMap[m.name]!)
  const derivedByMonth = months.map((m) => sumDerivedLineFeesForMonth(months, m.monthYear, derivedKeys))
  const autoValue = (monthYear: string, field: "feeTotal" | "adservingTechFees" | "production") =>
    props.autoMonths.find((am) => am.monthYear === monthYear)?.[field] || "$0.00"

  const setCell = (monthIndex: number, write: (month: BillingMonth) => void) => {
    const tempCopy = [...months]
    write(tempCopy[monthIndex]!)
    props.setMonths(tempCopy)
  }

  const rows: Array<{
    costKey: BillingCostKey
    label: string
    detail: string
    field: "feeTotal" | "adservingTechFees" | "production"
    total: number
    write: (month: BillingMonth, next: string) => void
  }> = [
    {
      costKey: "fee",
      label: "Agency fee (month total)",
      detail: "Total",
      field: "feeTotal",
      total: props.feeMonthSum,
      write: (m, next) => {
        m.feeTotal = next
      },
    },
    {
      costKey: "adServing",
      label: "Ad Serving",
      detail: "Tech fees",
      field: "adservingTechFees",
      total: months.reduce((acc, m) => acc + num(m.adservingTechFees), 0),
      write: (m, next) => {
        m.adservingTechFees = next
      },
    },
    {
      costKey: "production",
      label: "Production",
      detail: "Total",
      field: "production",
      total: months.reduce((acc, m) => acc + num(m.production), 0),
      write: (m, next) => {
        m.production = next
        if (m.mediaCosts?.production !== undefined) m.mediaCosts.production = next
      },
    },
  ]

  return (
    <AccordionItem value="manual-billing-costs">
      <AccordionTrigger className="text-left">Fees, Ad Serving &amp; Production</AccordionTrigger>
      <AccordionContent>
        <p className="mb-2 text-xs text-muted-foreground">
          Each Reset copies only that row from the auto schedule, month by month. Line items stay as they are.
        </p>
        <div className="mt-4 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[70px]">Reset bucket</TableHead>
                <TableHead className="w-[90px]">Pre-bill</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Details</TableHead>
                {months.map((m) => (
                  <TableHead key={m.monthYear} className="whitespace-nowrap text-right">
                    {m.monthYear}
                  </TableHead>
                ))}
                <TableHead className="text-right font-bold">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className="bg-muted/20">
                <TableCell colSpan={4} className="text-sm text-muted-foreground">
                  Line-derived agency fees
                </TableCell>
                {months.map((m, i) => (
                  <TableCell key={`derived-fee-${m.monthYear}`} className="num text-right">
                    {formatter.format(derivedByMonth[i]!)}
                  </TableCell>
                ))}
                <TableCell className="num text-right text-muted-foreground">
                  {formatter.format(derivedByMonth.reduce((a, b) => a + b, 0))}
                </TableCell>
              </TableRow>

              <TableRow className="border-0 hover:bg-transparent">
                <TableCell colSpan={4 + months.length + 1} className="py-1 text-xs text-muted-foreground">
                  <span className="num">Derived campaign fee: {formatter.format(props.derivedCampaignFee)}</span>
                  <span className="mx-2">·</span>
                  <span className="num">Current sum: {formatter.format(props.feeMonthSum)}</span>
                  {Math.abs(props.feeDrift) >= FEE_DRIFT_SHOWN_FROM ? (
                    <>
                      <span className="mx-2">·</span>
                      <span className="num text-tone-attention-fg">
                        Diff: {props.feeDrift >= 0 ? "+" : "−"}
                        {formatter.format(Math.abs(props.feeDrift))}
                      </span>
                    </>
                  ) : null}
                </TableCell>
              </TableRow>

              {Object.keys(props.extraFeesByMonth).length > 0 ? (
                <TableRow>
                  <TableCell colSpan={2} />
                  <TableCell className="font-medium">Extra fees</TableCell>
                  <TableCell className="text-muted-foreground">Added to the fee total</TableCell>
                  {months.map((m) => (
                    <TableCell key={`extra-fee-${m.monthYear}`} className="num text-right">
                      {formatter.format(props.extraFeesByMonth[m.monthYear] ?? 0)}
                    </TableCell>
                  ))}
                  <TableCell className="num text-right font-semibold">
                    {formatter.format(Object.values(props.extraFeesByMonth).reduce((a, b) => a + b, 0))}
                  </TableCell>
                </TableRow>
              ) : null}

              {rows.map((row) => (
                <TableRow key={row.costKey}>
                  <TableCell>
                    <Button type="button" variant="outline" size="sm" onClick={() => props.onCostReset(row.costKey)}>
                      Reset
                    </Button>
                  </TableCell>
                  <TableCell>
                    <Checkbox
                      checked={props.costPreBill[row.costKey]}
                      onCheckedChange={(next) => props.onCostPreBillToggle(row.costKey, Boolean(next))}
                    />
                  </TableCell>
                  <TableCell className="font-medium">{row.label}</TableCell>
                  <TableCell className="text-muted-foreground">{row.detail}</TableCell>
                  {months.map((month, monthIndex) => (
                    <TableCell key={month.monthYear} align="right">
                      <div className="space-y-1">
                        <ManualBillingSpreadsheetCostInput
                          cellKey={{ tableKey: "cost", rowKind: "cost", rowId: row.costKey, monthYear: month.monthYear }}
                          value={row.field === "production" ? month.production || "$0.00" : month[row.field]}
                          onBlur={(raw) =>
                            props.onCellCommit(
                              monthIndex,
                              row.costKey,
                              raw,
                              row.costKey === "production" ? "production" : undefined
                            )
                          }
                          onChange={(next) => setCell(monthIndex, (m) => row.write(m, next))}
                        />
                        <div className="num text-[10px] text-muted-foreground">
                          Auto: {autoValue(month.monthYear, row.field)}
                        </div>
                      </div>
                    </TableCell>
                  ))}
                  <TableCell className="num text-right font-semibold">{formatter.format(row.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </AccordionContent>
    </AccordionItem>
  )
}
