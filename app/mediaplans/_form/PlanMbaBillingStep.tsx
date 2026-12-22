"use client"

import type { ComponentProps, ReactNode } from "react"

import { MbaBillingAutoCalcSummary } from "@/components/billing/MbaBillingAutoCalcSummary"
import { KPISection } from "@/components/kpis/KPISection"
import { Button } from "@/components/ui/button"

import { PlanExtraFees } from "./PlanExtraFees"
import { PlanStepHeading } from "./planFormChrome"

/**
 * Step 03, MBA and billing, for both plan pages (S3 A2.3): the heading, the
 * billing summary with its Open button, the extra fees, and the KPI card. The page keeps
 * the section frame, the billing window itself and what only it shows (edit's
 * override load notice and its partial MBA reset).
 */
export function PlanMbaBillingStep(props: {
  /** Shown above the grid (edit: billing overrides that failed to load). */
  notice?: ReactNode
  summary: ComponentProps<typeof MbaBillingAutoCalcSummary>
  onOpenBilling: () => void
  /** Buttons after "Open MBA & billing" (edit: reset approvals). */
  extraActions?: ReactNode
  /** The line beside the buttons. */
  note: ReactNode
  kpis: ComponentProps<typeof KPISection>
  /** Extra fees inside the fee total (Q1006). */
  extraFees: ComponentProps<typeof PlanExtraFees>
}) {
  return (
    <>
      <PlanStepHeading step="mba-billing" description="Review draft investment totals, billing months, and KPI assumptions." />
      {props.notice}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3 xl:gap-7 2xl:gap-8 xl:items-stretch">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
          <MbaBillingAutoCalcSummary {...props.summary} />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="action" onClick={props.onOpenBilling}>
              Open MBA &amp; billing
            </Button>
            {props.extraActions}
            {props.note}
          </div>
          <PlanExtraFees {...props.extraFees} />
        </div>

        <div
          id="builder-section-kpis"
          className="flex h-full min-w-0 flex-col overflow-visible rounded-card border border-border bg-surface-panel shadow-e0 scroll-mt-24"
        >
          <div className="border-b border-border bg-[var(--fill-track)] px-6 pb-3 pt-5">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">KPIs</h3>
          </div>
          <div className="px-4 py-3 overflow-x-auto">
            <KPISection {...props.kpis} />
          </div>
        </div>
      </div>
    </>
  )
}
