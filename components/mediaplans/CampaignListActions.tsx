"use client"

import { CampaignRowActions, hasPublishedVersionFromPointer } from "@/components/campaign/CampaignRowActions"

export type CampaignListActionsPlan = {
  mba_number: string
  version_number: number
  mp_client_name: string
  campaign_name: string
  published_version_id?: number | null
}

export function slugifyClientName(name?: string | null): string {
  if (!name || typeof name !== "string") return ""
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .trim()
}

/** Campaigns table row: the same Open (version) and Download (MBA, media plan) menus as the card. */
export function CampaignListActions({ plan }: { plan: CampaignListActionsPlan }) {
  return (
    <div role="group" aria-label={`Actions for ${plan.campaign_name || plan.mba_number}`}>
      <CampaignRowActions
        layout="inline"
        mbaNumber={plan.mba_number}
        versionNumber={plan.version_number}
        clientSlug={slugifyClientName(plan.mp_client_name)}
        canEdit
        hasPublishedVersion={hasPublishedVersionFromPointer(plan.published_version_id)}
      />
    </div>
  )
}
