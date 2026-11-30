"use client"

import { CampaignExportsSection } from "@/components/dashboard/CampaignExportsSection"

import { datesOutsideCampaignText } from "./builderIssues"
import { PlanStepHeading } from "./planFormChrome"

/**
 * Step 04, Review and files, for both plan pages (S3 A2.4): the heading, the
 * flight dates warning and the files summary. The save and download actions
 * live in the pinned bar.
 */

const DESCRIPTION = {
  create: "Generate draft files or save the campaign once allocations and billing are ready.",
  edit: "Save the campaign or generate and download files once allocations and billing are ready.",
} as const

export function PlanReviewStep(props: {
  mode: "create" | "edit"
  mbaNumber: string | null | undefined
  lineItemCount: number
  isBusy: boolean
  dateWarning: { hasViolation: boolean; offendingCount: number }
}) {
  const { mode, mbaNumber } = props
  return (
    <section
      id="review-export"
      data-create-step={mode === "create" || undefined}
      className="scroll-mt-[18px] rounded-frame border border-border bg-card p-4 shadow-e1 sm:p-5"
    >
      <PlanStepHeading step="review-export" description={DESCRIPTION[mode]} />

      {props.dateWarning.hasViolation ? (
        <div className="mb-4 rounded-card border border-pacing-critical bg-pacing-critical-bg p-3 text-sm font-medium text-status-critical-fg">
          {datesOutsideCampaignText(props.dateWarning.offendingCount)}
        </div>
      ) : null}

      <CampaignExportsSection
        variant="inline"
        mbaNumber={mbaNumber?.trim() ? String(mbaNumber) : "—"}
        lineItemCount={props.lineItemCount}
        isBusy={props.isBusy}
        className="max-w-full"
      >
        <p className="max-w-md text-xs text-muted-foreground">
          Use the pinned action bar to save, publish MBA, and download campaign files.
        </p>
      </CampaignExportsSection>
    </section>
  )
}
