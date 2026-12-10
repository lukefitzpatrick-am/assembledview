"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"

import { CreateCampaignScreen } from "@/components/campaignSetup/CreateCampaignScreen"
import { clientFeatureOn } from "@/lib/features/client"

/** Create campaign (phase A). With campaign_shell_create off, the plan form opens as before. */
export default function NewCampaignPage() {
  const router = useRouter()
  const on = clientFeatureOn("campaign_shell_create")
  useEffect(() => {
    if (!on) router.replace("/mediaplans/create")
  }, [on, router])
  return on ? <CreateCampaignScreen /> : null
}
