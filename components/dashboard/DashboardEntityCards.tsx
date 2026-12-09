"use client"

import type { ReactNode } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CampaignRowActions, hasPublishedVersionFromPointer } from "@/components/campaign/CampaignRowActions"
import { CampaignStatusBadge } from "@/components/campaign/CampaignStatusBadge"
import { mediaChannelTagRowClassName } from "@/components/dashboard/MediaChannelTag"
import { cn } from "@/lib/utils"

/** Narrow shape for dashboard campaign rows. */
export type DashboardCampaignPlanCardModel = {
  id: number
  mp_clientname: string
  mp_campaignname: string
  mp_mba_number: string
  mp_version: number
  mp_campaignstatus: string
  mp_campaigndates_start: string
  mp_campaigndates_end: string
  mp_campaignbudget: number
  published_version_id?: number | null
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <div className="mt-1 text-sm text-foreground">{children}</div>
    </div>
  )
}

export function DashboardCampaignPlanCard({
  plan,
  formatDate,
  formatCurrency,
  mediaTypeTags,
  showStatus,
  statusBadgeClassName: _statusBadgeClassName,
  clientSlug,
  canEdit,
}: {
  plan: DashboardCampaignPlanCardModel
  formatDate: (dateString: string) => string
  formatCurrency: (amount: number) => string
  mediaTypeTags: ReactNode
  showStatus: boolean
  statusBadgeClassName: string
  clientSlug: string
  canEdit: boolean
}) {
  return (
    <Card className="interactive flex h-full flex-col overflow-hidden">
      <CardHeader className="space-y-1 pb-3 pt-4 px-5">
        <CardTitle className="text-base font-semibold leading-snug line-clamp-2">{plan.mp_campaignname}</CardTitle>
        <p className="text-sm text-muted-foreground line-clamp-2">{plan.mp_clientname}</p>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 px-5 pb-5 pt-2">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label="MBA number">{plan.mp_mba_number}</Field>
          <Field label="Version">{plan.mp_version}</Field>
          <Field label="Start date">{formatDate(plan.mp_campaigndates_start)}</Field>
          <Field label="End date">{formatDate(plan.mp_campaigndates_end)}</Field>
          <Field label="Budget" className="col-span-2">
            <span className="font-semibold text-foreground">{formatCurrency(plan.mp_campaignbudget)}</span>
          </Field>
        </div>
        {showStatus ? (
          <Field label="Status">
            <CampaignStatusBadge
              status={plan.mp_campaignstatus}
              startDate={plan.mp_campaigndates_start || null}
              endDate={plan.mp_campaigndates_end || null}
            />
          </Field>
        ) : null}
        <Field label="Media types">
          <div className={mediaChannelTagRowClassName}>{mediaTypeTags}</div>
        </Field>
        <div className="mt-auto border-t border-border/40 pt-3">
          <CampaignRowActions
            layout="columns"
            mbaNumber={plan.mp_mba_number}
            versionNumber={plan.mp_version}
            clientSlug={clientSlug}
            canEdit={canEdit}
            hasPublishedVersion={hasPublishedVersionFromPointer(plan.published_version_id)}
          />
        </div>
      </CardContent>
    </Card>
  )
}

export function dashboardCampaignGridClassName(scroll: boolean) {
  return cn(
    "grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4",
    scroll && "max-h-[1008px] overflow-y-auto pr-2 scrollbar-thin",
  )
}
