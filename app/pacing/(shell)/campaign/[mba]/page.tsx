import { Suspense } from "react"
import { CampaignOverviewClient } from "./CampaignOverviewClient"

export default function PacingCampaignOverviewPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
      <CampaignOverviewClient />
    </Suspense>
  )
}
