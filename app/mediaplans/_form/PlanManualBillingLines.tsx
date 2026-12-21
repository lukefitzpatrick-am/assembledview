"use client"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ManualBillingSpreadsheetLineItemInput } from "@/components/billing/ManualBillingSpreadsheetLineItemInput"
import type { BillingLineMode } from "@/lib/billing/applyBillingLineMode"
import { isBillingBalancerEnabled } from "@/lib/billing/balancer"
import { getMediaTypeHeadersForSchedule } from "@/lib/billing/mediaTypeHeaders"
import { getLineBalancingMonth } from "@/lib/billing/rebalanceLineOnSchedule"
import { syncLineItemMonthlyAmountAcrossAllMonthRows } from "@/lib/billing/syncLineItemAmountAcrossMonthRows"
import type { BillingLineItem, BillingMonth } from "@/lib/billing/types"
import { billingOverrideLineIdsMatch } from "@/lib/finance/manualBillingOverridesUi"

import { mediaKeyMap } from "./planChannels"

/**
 * The billing window's line sections, one per enabled media channel, for both
 * plan pages (C-280 R2): reset, Prebill, billing mode, a cell per month, and
 * the media total (and ad serving total on edit). A client-pays line's cells
 * are read only.
 * The page keeps the Provider, the Accordion and the fees, ad serving and
 * production section.
 */
export function PlanManualBillingLines(props: {
  mediaTypes: ReadonlyArray<{ name: string; label: string; component?: unknown }>
  /** Channel switch per media type name (`mp_search` and so on). */
  mediaFlags: Readonly<Record<string, boolean>>
  months: BillingMonth[]
  setMonths: (months: BillingMonth[]) => void
  formatter: Intl.NumberFormat
  scopeLines: ReadonlyArray<{ lineItemId: string; flags: { clientPaysForMedia: boolean } }>
  onResetLine: (mediaKey: string, lineItemId: string) => void
  onPreBillToggle: (mediaKey: string, lineItemId: string, checked: boolean) => void
  setLineBillingMode: (lineItemId: string, mode: BillingLineMode) => void
  /**
   * Edit's billing lines carry their ad serving split; create's are built without
   * ad serving rates, so the column would read $0.00 there. Default true.
   */
  showAdServingTotal?: boolean
  /** A typed cell left (the page's `handleManualBillingChange(monthIndex, "lineItem", ...)`). */
  onCellCommit: (monthIndex: number, mediaKey: string, lineItemId: string, monthYear: string, raw: string) => void
}) {
  const { months, formatter } = props
  const monthYears = months.map((m) => m.monthYear)
  const balOn = isBillingBalancerEnabled()
  const showAdServing = props.showAdServingTotal !== false

  return (
    <>
      {props.mediaTypes
        .filter((medium) => medium.name !== "mp_production")
        .filter((medium) => props.mediaFlags[medium.name] && medium.component)
        .map((medium) => {
          const mediaKey = mediaKeyMap[medium.name]!
          const headers = getMediaTypeHeadersForSchedule(mediaKey)
          const firstMonth = months[0]
          const lineItems = firstMonth?.lineItems?.[mediaKey as keyof typeof firstMonth.lineItems] as
            | BillingLineItem[]
            | undefined
          if (!lineItems || lineItems.length === 0) return null

          return (
            <AccordionItem key={medium.name} value={`manual-billing-${medium.name}`}>
              <AccordionTrigger className="text-left">{medium.label}</AccordionTrigger>
              <AccordionContent>
                <div className="mt-4 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[90px]">Reset row</TableHead>
                        <TableHead className="w-[90px]">Pre-bill</TableHead>
                        <TableHead className="w-[150px]">Billing mode</TableHead>
                        <TableHead>{headers.header1}</TableHead>
                        <TableHead>{headers.header2}</TableHead>
                        {months.map((m) => (
                          <TableHead key={m.monthYear} className="whitespace-nowrap text-right">
                            {m.monthYear}
                          </TableHead>
                        ))}
                        <TableHead className="text-right font-bold">Media Total</TableHead>
                        {showAdServing ? <TableHead className="text-right">Ad Serving Total</TableHead> : null}
                      </TableRow>
                    </TableHeader>

                    <TableBody>
                      {lineItems.map((lineItem) => {
                        const balMonth = balOn ? getLineBalancingMonth(lineItem.id, monthYears) : ""
                        const clientPays = Boolean(
                          props.scopeLines.find((l) => billingOverrideLineIdsMatch(l.lineItemId, lineItem.id))
                            ?.flags.clientPaysForMedia
                        )
                        return (
                          <TableRow key={lineItem.id}>
                            <TableCell>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => props.onResetLine(mediaKey, lineItem.id)}
                              >
                                Reset
                              </Button>
                            </TableCell>
                            <TableCell>
                              <Checkbox
                                checked={Boolean(lineItem.preBill)}
                                onCheckedChange={(next) => props.onPreBillToggle(mediaKey, lineItem.id, Boolean(next))}
                              />
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2 whitespace-nowrap">
                                <Switch
                                  checked={lineItem.billingMode === "manual"}
                                  aria-label={`Set ${lineItem.header1} ${lineItem.header2} billing mode`}
                                  onCheckedChange={(checked) =>
                                    props.setLineBillingMode(lineItem.id, checked ? "manual" : "auto")
                                  }
                                />
                                <span className="text-sm text-muted-foreground">
                                  {lineItem.billingMode === "manual" ? "Manual" : "Follow auto"}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell>{lineItem.header1}</TableCell>
                            <TableCell>{lineItem.header2}</TableCell>
                            {months.map((month, monthIndex) => {
                              const isBal = balOn && month.monthYear === balMonth
                              return (
                                <TableCell key={month.monthYear} align="right">
                                  <ManualBillingSpreadsheetLineItemInput
                                    key={`${lineItem.id}__${month.monthYear}`}
                                    cellKey={{
                                      tableKey: mediaKey,
                                      rowKind: "lineItem",
                                      rowId: lineItem.id,
                                      monthYear: month.monthYear,
                                    }}
                                    className="w-28 text-right"
                                    amount={lineItem.monthlyAmounts?.[month.monthYear] || 0}
                                    formatter={formatter}
                                    isBalancingMonth={isBal}
                                    disabled={clientPays}
                                    onAmountChange={(numericValue) => {
                                      if (isBal || clientPays) return
                                      const tempCopy = [...months]
                                      syncLineItemMonthlyAmountAcrossAllMonthRows(
                                        tempCopy,
                                        mediaKey,
                                        lineItem.id,
                                        month.monthYear,
                                        numericValue
                                      )
                                      props.setMonths(tempCopy)
                                    }}
                                    onCommit={(raw) => {
                                      if (isBal || clientPays) return
                                      props.onCellCommit(monthIndex, mediaKey, lineItem.id, month.monthYear, raw)
                                    }}
                                  />
                                </TableCell>
                              )
                            })}
                            <TableCell className="num text-right font-semibold">
                              {formatter.format(lineItem.totalAmount || 0)}
                            </TableCell>
                            {showAdServing ? (
                              <TableCell className="num text-right text-muted-foreground">
                                {formatter.format(lineItem.totalAdServingAmount || 0)}
                              </TableCell>
                            ) : null}
                          </TableRow>
                        )
                      })}
                    </TableBody>

                    <TableFooter>
                      <TableRow className="border-t-2 bg-muted/30 font-bold">
                        <TableCell colSpan={5}>Subtotal</TableCell>
                        {months.map((m) => (
                          <TableCell key={m.monthYear} className="num text-right">
                            {formatter.format(
                              lineItems.reduce((sum, li) => sum + (li.monthlyAmounts?.[m.monthYear] || 0), 0)
                            )}
                          </TableCell>
                        ))}
                        <TableCell className="num text-right">
                          {formatter.format(lineItems.reduce((sum, li) => sum + (li.totalAmount || 0), 0))}
                        </TableCell>
                        {showAdServing ? (
                          <TableCell className="num text-right text-muted-foreground">
                            {formatter.format(lineItems.reduce((sum, li) => sum + (li.totalAdServingAmount || 0), 0))}
                          </TableCell>
                        ) : null}
                      </TableRow>
                    </TableFooter>
                  </Table>
                </div>
              </AccordionContent>
            </AccordionItem>
          )
        })}
    </>
  )
}
