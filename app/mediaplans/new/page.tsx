"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"

import { CreateCampaignScreen, type PrefillResult } from "@/components/campaignSetup/CreateCampaignScreen"
import { pickPrefillFile, type CampaignPrefill } from "@/lib/campaignSetup/avaPrefill"
import { clientFeatureOn } from "@/lib/features/client"

/** AVA reads the newest dropped file it can read (switch campaign_shell_ava_prefill). */
async function avaPrefill(files: File[], clientId: number | null): Promise<PrefillResult | null> {
  const file = pickPrefillFile(files)
  if (!file) return { fields: {}, note: "AVA can't read these files, so fill the fields by hand." }
  const form = new FormData()
  form.append("file", file)
  if (clientId) form.append("clientId", String(clientId))
  const res = await fetch("/api/campaigns/setup/prefill", { method: "POST", body: form }).catch(() => null)
  const out = ((await res?.json().catch(() => null)) ?? {}) as { fields?: CampaignPrefill; error?: string }
  if (!res?.ok || !out.fields) return { fields: {}, note: out.error ?? "AVA could not read the brief. Fill the fields by hand." }
  const found = Object.keys(out.fields).length
  return {
    fields: out.fields,
    note: found ? `AVA read ${file.name}. Check each field it filled.` : `AVA read ${file.name} but found no name, dates or budget in it.`,
  }
}

/** Create campaign (phase A). With campaign_shell_create off, the plan form opens as before. */
export default function NewCampaignPage() {
  const router = useRouter()
  const on = clientFeatureOn("campaign_shell_create")
  const avaOn = clientFeatureOn("campaign_shell_ava_prefill")
  useEffect(() => {
    if (!on) router.replace("/mediaplans/create")
  }, [on, router])
  return on ? <CreateCampaignScreen prefill={avaOn ? avaPrefill : undefined} /> : null
}
