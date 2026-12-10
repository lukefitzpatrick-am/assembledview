"use client"

import { useParams } from "next/navigation"
import { Suspense } from "react"

import { CampaignShellPage } from "@/components/campaignSetup/CampaignShellPage"

/** The campaign page for a campaign with no plan yet (phase A). Any other campaign goes on to its edit page. */
export default function CampaignPage() {
  const params = useParams<{ mba_number: string }>()
  const mba = decodeURIComponent(String(params?.mba_number ?? ""))
  return (
    <Suspense fallback={null}>
      <CampaignShellPage mba={mba} />
    </Suspense>
  )
}
