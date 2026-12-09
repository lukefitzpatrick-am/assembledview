"use client"

import { useEffect, useState } from "react"
import type { CampaignDetailPayload } from "@/lib/pacing/detail/types"

/** Loads a campaign's daily rows (same route as the campaign detail). Used by the line deep dive and the campaign overview. */
export function useCampaignDaily(mba: string | null, asOfDate: string) {
  const [payload, setPayload] = useState<CampaignDetailPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!mba) return
    let cancelled = false
    setPayload(null)
    setError(null)
    const qs = new URLSearchParams({ asOfDate })
    fetch(`/api/pacing/campaign/${encodeURIComponent(mba)}?${qs}`, {
      credentials: "include",
    })
      .then(async (r) => {
        if (!r.ok) {
          const body = (await r.json().catch(() => null)) as {
            error?: string
          } | null
          throw new Error(body?.error || `HTTP ${r.status}`)
        }
        return (await r.json()) as CampaignDetailPayload
      })
      .then((json) => {
        if (!cancelled) setPayload(json)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [mba, asOfDate])
  return { payload, error }
}
